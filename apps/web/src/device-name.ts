/** Short name for the device list, such as "Edge, Windows". The person's own words are not needed. */
export function deviceName(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'Browser';
  const system = /Windows/.exec(userAgent)?.[0] ?? /Android|Mac|Linux/.exec(userAgent)?.[0];
  return system === undefined ? browser : `${browser}, ${system}`;
}
