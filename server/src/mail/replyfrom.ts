import type { ApiAddress, ApiIdentity } from '@seamless/shared';

/** Match verified delivery metadata first, then the visible recipients, among configured senders. */
export function matchReplyIdentity(args: {
  deliveredTo: string | null;
  to: ApiAddress[];
  cc: ApiAddress[];
  owningAccountId: number;
  identities: ApiIdentity[];
}): ApiIdentity | undefined {
  const owned = args.identities.filter((identity) => identity.accountId === args.owningAccountId);
  const candidates = [args.deliveredTo, ...args.to.map((address) => address.email), ...args.cc.map((address) => address.email)];
  for (const candidate of candidates) {
    const email = candidate?.trim().toLowerCase();
    if (!email) continue;
    const matches = (identity: ApiIdentity) => identity.email.toLowerCase() === email;
    const sender = owned.find(matches) ?? args.identities.find(matches);
    if (sender) return sender;
  }
  return owned.find((identity) => identity.isDefault) ?? owned[0] ?? args.identities[0];
}
