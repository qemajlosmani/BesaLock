import type { SyncResponse } from '@besalock/core';
import { text, type Caller, type Context } from '../context.ts';
import { apiEntry, apiRecord } from '../vaults/service.ts';

/** Everything the caller may see that changed after `since`. */
export function changesSince(context: Context, caller: Caller, since: number): SyncResponse {
  const { db } = context;
  return db.transaction(() => {
    const user = db.user(caller.userId);
    const cursor = db.currentChange();
    const active = user?.active === true;
    const memberships = active ? db.membershipsOf(caller.userId) : [];
    return {
      cursor,
      active,
      companyLog: db
        .companyRecords(caller.companyId, since)
        .map((r) => ({ record: text(r.record), signature: text(r.signature) })),
      rootWrap: active && user.rootWrap !== null ? text(user.rootWrap) : null,
      vaults: memberships.flatMap(({ vaultId, since: joined }) => {
        const vault = db.vault(vaultId);
        if (vault === undefined) return [];
        // Someone who just joined has seen nothing of this vault yet.
        const from = joined > since ? 0 : since;
        return [
          {
            vaultId,
            info: { epoch: vault.infoEpoch, box: text(vault.infoBox) },
            log: db.vaultRecords(vaultId, from).map(apiRecord),
            versions: Object.fromEntries(db.entryHeads(vaultId).map((h) => [h.entryId, h.version])),
            entries: db.entriesSince(vaultId, from).map(apiEntry),
          },
        ];
      }),
      ended: active
        ? db
            .endedMemberships(caller.userId, since)
            .map(({ vaultId, since: joined, removedAt }) => ({
              vaultId,
              log: db
                .vaultRecords(vaultId, joined > since ? 0 : since)
                .filter((row) => row.change <= (removedAt ?? 0))
                .map(apiRecord),
            }))
        : [],
    };
  });
}
