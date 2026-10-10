import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DIRECT_URL || process.env.DATABASE_URL,
    },
  },
});

async function main() {
  console.log('--- Unifying all cases to PHC Bhubaneswar ---');

  const targetFacility = await prisma.facility.findFirst({
    where: { name: { contains: 'Bhubaneswar' } },
  });
  if (!targetFacility) {
    throw new Error('Target facility PHC Bhubaneswar not found');
  }

  console.log(`Target facility: ${targetFacility.name} (${targetFacility.id})`);

  // Update all cases to target facility
  const casesUpdated = await prisma.case.updateMany({
    data: { facilityId: targetFacility.id },
  });
  console.log(`Updated ${casesUpdated.count} cases to ${targetFacility.name}.`);

  // Update all patients to target facility
  const patientsUpdated = await prisma.patient.updateMany({
    data: { facilityId: targetFacility.id },
  });
  console.log(`Updated ${patientsUpdated.count} patients to ${targetFacility.name}.`);

  // Update all referrals fromFacilityId to target facility so staff can manage them
  const referralsUpdated = await prisma.referral.updateMany({
    data: { fromFacilityId: targetFacility.id },
  });
  console.log(`Updated ${referralsUpdated.count} referrals to origin ${targetFacility.name}.`);

  // Update notifications
  const notifsUpdated = await prisma.notification.updateMany({
    data: { facilityId: targetFacility.id },
  });
  console.log(`Updated ${notifsUpdated.count} notifications.`);

  console.log('--- Successfully unified all cases to PHC Bhubaneswar! ---');
}

main()
  .catch((e) => {
    console.error('Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
