import { escapeUTF8 } from "entities";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export function signInMail(appName: string, to: string, url: string): Mail {
  const end = "The link works once and expires in 15 minutes. If you did not ask for it, ignore this email.";
  return {
    to,
    subject: `Sign in to ${appName}`,
    text: `Click to sign in to ${appName}:\n\n${url}\n\n${end}`,
    html: `<p>Click to sign in to ${escapeUTF8(appName)}:</p><p><a href="${escapeUTF8(url)}">Sign in</a></p><p>${end}</p>`,
  };
}

export function deletionMail(appName: string, to: string, url: string, { removes, instructions }: { removes: string; instructions: string }): Mail {
  const start = `You asked to delete your ${appName} account. This removes ${removes} and everything else in it, and can't be undone.`;
  const end = "The link expires in an hour. If you didn't ask for this, ignore this email and nothing changes.";
  return {
    to,
    subject: `Confirm deleting your ${appName} account`,
    text: `${start}\n\n${instructions}\n\n${url}\n\n${end}`,
    html: `<p>${escapeUTF8(start)}</p><p>${escapeUTF8(instructions)}</p><p><a href="${escapeUTF8(url)}">Delete my account</a></p><p>${end}</p>`,
  };
}
