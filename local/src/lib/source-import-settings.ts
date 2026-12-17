import { prisma } from "./prisma";

export async function getAllowUnsafeSubscriptionSources(): Promise<boolean> {
  const admin = await prisma.localAdmin.findFirst({
    where: { isAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { allowUnsafeSubscriptionSources: true },
  });

  return admin?.allowUnsafeSubscriptionSources ?? false;
}
