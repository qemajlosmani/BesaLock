import {
  activeUser,
  applyCompanyRecord,
  decodeCompanyRecord,
  type AppendCompanyRequest,
  type CompanyId,
  type CompanyState,
  type CreateCompanyRequest,
  type UserId,
} from '@besalock/core';
import { equalBytes, hash, randomBytes, utf8ToBytes } from '@besalock/crypto';
import type * as z from 'zod';
import type { acceptInvitationRequest } from '@besalock/core';
import { addAccount } from '../auth/service.ts';
import { buffer, text, type Caller, type Context } from '../context.ts';
import { Refusal } from '../refusal.ts';
import { addVault } from '../vaults/service.ts';

const INVITATION_LIFETIME = 7 * 24 * 60 * 60_000;
const codeHash = (code: string) =>
  text(hash(utf8ToBytes(code.toUpperCase().replace(/[\s-]/g, ''))));

/** One-time code that allows one company to be set up on this server. */
export function newServerCode(context: Context): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ2';
  const code = Array.from(randomBytes(20), (byte) => alphabet.charAt(byte & 31)).join('');
  context.db.setSetting('setup_code', codeHash(code));
  return code.replace(/(.{5})(?=.)/g, '$1-');
}
export const hasCompany = (context: Context): boolean => context.db.currentChange() > 0;

export function createCompany(
  context: Context,
  request: CreateCompanyRequest,
  address: string,
): string {
  if (!context.signIns.allow(`setup ${address}`, 10)) throw new Refusal('too_many_attempts');
  const companyId = request.companyId as CompanyId;
  return context.change(companyId, (change, keep) => {
    const expected = context.db.setting('setup_code');
    const given = codeHash(request.serverCode);
    if (expected === undefined || !equalBytes(buffer(expected), buffer(given)))
      throw new Refusal('invalid_setup_code');
    if (context.db.companyRecords(companyId).length > 0) throw new Refusal('invalid_request');

    const signed = {
      record: buffer(request.record.record),
      signature: buffer(request.record.signature),
    };
    let company = applyCompanyRecord(null, signed, companyId);
    const founder = decodeCompanyRecord(signed.record);
    if (company === undefined || founder?.userId !== request.account.accountId)
      throw new Refusal('invalid_request');
    context.db.addCompanyRecord({ companyId, seq: 1, ...signed, change });
    if (request.name !== null) {
      const name = {
        record: buffer(request.name.record),
        signature: buffer(request.name.signature),
      };
      if (decodeCompanyRecord(name.record)?.action !== 'name') throw new Refusal('invalid_request');
      company = applyCompanyRecord(company, name, companyId);
      if (company === undefined) throw new Refusal('invalid_request');
      context.db.addCompanyRecord({ companyId, seq: 2, ...name, change });
    }
    const token = addAccount(context, companyId, founder.email, request.account, {
      active: true,
      rootWrap: buffer(request.rootWrap),
    });
    keep.company = company;
    keep.vault = addVault(context, company, request.account.accountId, request.vault, change);
    context.db.setSetting('setup_code', null);
    context.log(companyId, request.account.accountId, 'company_created');
    return token;
  });
}

function requireOwner(context: Context, caller: Caller): CompanyState {
  const company = context.company(caller.companyId);
  if (activeUser(company, caller.userId as UserId)?.role !== 'owner')
    throw new Refusal('not_allowed');
  return company;
}

export function appendCompanyRecord(
  context: Context,
  caller: Caller,
  request: AppendCompanyRequest,
): void {
  const before = requireOwner(context, caller);
  const { companyId } = caller;
  context.change(companyId, (change, keep) => {
    const signed = {
      record: buffer(request.record.record),
      signature: buffer(request.record.signature),
    };
    const record = decodeCompanyRecord(signed.record);
    if (record === undefined) throw new Refusal('invalid_request');
    if (record.seq !== before.seq + 1) throw new Refusal('version_conflict');
    const after = applyCompanyRecord(before, signed, companyId);
    if (after === undefined) throw new Refusal('invalid_request');
    const { userId } = record;

    if (record.action === 'add') {
      const invitation = context.db.invitation(request.invitationId ?? '');
      if (
        invitation?.companyId !== companyId ||
        invitation.userId !== userId ||
        userId === null ||
        invitation.email !== record.email
      )
        throw new Refusal('invalid_request');
      context.db.setUser(userId, { active: true });
      context.db.removeInvitation(invitation.id);
      context.log(companyId, caller.userId, 'user_added', { subjectId: userId });
    } else if (record.action === 'revoke' && userId !== null) {
      context.db.setUser(userId, { active: false, rootWrap: null });
      context.db.removeOtherDevices(userId, null);
      context.log(companyId, caller.userId, 'user_revoked', { subjectId: userId });
    } else if (record.action === 'role' && userId !== null) {
      if (record.role === 'member') context.db.setUser(userId, { rootWrap: null });
      context.log(companyId, caller.userId, 'user_role_changed', { subjectId: userId });
    } else if (record.action === 'name') context.log(companyId, caller.userId, 'company_named');
    for (const wrap of request.rootWraps) {
      if (activeUser(after, wrap.recipientId as UserId)?.role !== 'owner')
        throw new Refusal('invalid_request');
      context.db.setUser(wrap.recipientId, { rootWrap: buffer(wrap.wrapped) });
    }
    context.db.addCompanyRecord({ companyId, seq: record.seq, ...signed, change });
    keep.company = after;
  });
}

export function createInvitation(
  context: Context,
  caller: Caller,
  request: { invitationId: string; email: string },
): void {
  requireOwner(context, caller);
  const email = request.email.toLowerCase();
  if (context.db.userByEmail(email) !== undefined) throw new Refusal('email_taken');
  if (context.db.invitation(request.invitationId) !== undefined)
    throw new Refusal('invalid_request');
  const now = context.now();
  context.change(caller.companyId, () => {
    context.db.addInvitation({
      id: request.invitationId,
      companyId: caller.companyId,
      email,
      createdAt: now,
      expiresAt: now + INVITATION_LIFETIME,
    });
    context.log(caller.companyId, caller.userId, 'invited');
  });
}

export function listInvitations(context: Context, caller: Caller) {
  requireOwner(context, caller);
  return context.db.invitations(caller.companyId, context.now()).map((i) => ({
    invitationId: i.id,
    email: i.email,
    createdAt: i.createdAt,
    expiresAt: i.expiresAt,
    answer:
      i.userId === null || i.signingKey === null || i.sharingKey === null || i.mac === null
        ? null
        : {
            userId: i.userId,
            signingKey: text(i.signingKey),
            sharingKey: text(i.sharingKey),
            mac: text(i.mac),
          },
  }));
}

function openInvitation(context: Context, id: string, address: string) {
  if (!context.signIns.allow(`invitation ${address}`, 100)) throw new Refusal('too_many_attempts');
  const invitation = context.db.invitation(id);
  if (invitation?.userId !== null || invitation.expiresAt < context.now())
    throw new Refusal('not_found');
  return invitation;
}

/** For someone who has the link but no account yet. */
export function showInvitation(context: Context, id: string, address: string) {
  const { companyId, email } = openInvitation(context, id, address);
  const companyLog = context.db
    .companyRecords(companyId)
    .map((r) => ({ record: text(r.record), signature: text(r.signature) }));
  return { companyId, email, companyLog };
}

export function acceptInvitation(
  context: Context,
  id: string,
  request: z.infer<typeof acceptInvitationRequest>,
  address: string,
): string {
  const invitation = openInvitation(context, id, address);
  const companyId = invitation.companyId as CompanyId;
  return context.change(companyId, () => {
    const waiting = { active: false, rootWrap: null };
    const token = addAccount(context, companyId, invitation.email, request.account, waiting);
    context.db.answerInvitation(id, {
      userId: request.account.accountId,
      signingKey: buffer(request.signingKey),
      sharingKey: buffer(request.sharingKey),
      mac: buffer(request.mac),
    });
    context.log(companyId, request.account.accountId, 'invitation_answered');
    return token;
  });
}
