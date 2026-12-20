/** Older saved alerts and queued pushes carry the full journey report in their body. */
export function alertPreview(title: string, body: string): string {
  if (/timing unconfirmed/i.test(title)) return 'Allow your usual transfer time.';
  if (/platform \S+$/i.test(title)) return 'Follow the signs to the updated platform.';

  const backup = body.match(/Provisional alternative: train ([\w-]+) from (.+?), (.+?) IST\./);
  if (backup && /short|at risk|earlier change|cancelled|departed|\b[0-4] min spare/i.test(title))
    return `Possible backup: ${backup[1]} from ${backup[2]}, ${backup[3]}.`;
  if (/short|at risk|cancelled|departed/i.test(title)) return 'Open your journey for other travel options.';
  if (/\b[0-4] min spare/i.test(title)) return 'Head to your next platform now.';
  if (/min spare|more time to connect/i.test(title)) return 'Continue to your next platform.';
  return body.length <= 90 ? body : 'Open the details for this train update.';
}
