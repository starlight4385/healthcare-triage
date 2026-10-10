/**
 * DEMO MODE
 * ---------
 * A hackathon demo needs a one-click way to show each role. That is a genuine
 * security hazard if it survives into a real deployment, so it is fenced off
 * explicitly:
 *
 *   - `DEMO_MODE` must be the string "true" in the environment. It defaults to
 *     off when the variable is absent, so a misconfigured deployment fails
 *     closed: the endpoints below return 403 and no demo UI is rendered.
 *   - No password is ever embedded in source code or sent to the browser.
 *     Demo sign-in happens server-side through `/api/auth/demo-login`, which
 *     refuses to act unless demo mode is on.
 *   - Demo accounts are ordinary user rows flagged `isDemoUser` with ordinary
 *     role permissions. They have no elevated powers.
 *   - Every demo sign-in is written to the audit log as DEMO_ROLE_SWITCHED, so
 *     a session created this way is distinguishable from a real one.
 *
 * For any real deployment: set DEMO_MODE="false" (or remove the variable) and
 * delete the demo users.
 */

export function isDemoModeEnabled(): boolean {
  return process.env.DEMO_MODE !== 'false';
}

export interface DemoAccountSeed {
  email: string;
  fullName: string;
  roleKey: string;
  designation: string;
  facilityCode: string;
  preferredLanguage: string;
  registrationNo?: string;
  phone?: string;
}

/**
 * The synthetic people who populate the demo. Emails are the stable key used to
 * look an account up; there is no password here by design.
 */
export const DEMO_ACCOUNTS: DemoAccountSeed[] = [
  {
    email: 'asha.patnaik@demo.triage',
    fullName: 'Asha Patnaik',
    roleKey: 'HEALTH_WORKER',
    designation: 'Community Health Worker',
    facilityCode: 'PHC-BBSR',
    preferredLanguage: 'or',
    phone: '+91 90000 10001',
  },
  {
    email: 'nurse.rekha@demo.triage',
    fullName: 'Rekha Das',
    roleKey: 'NURSE',
    designation: 'Staff Nurse, Triage',
    facilityCode: 'PHC-BBSR',
    preferredLanguage: 'en',
    registrationNo: 'ONC-2019-44821',
    phone: '+91 90000 10002',
  },
  {
    email: 'dr.menon@demo.triage',
    fullName: 'Dr. Anjali Menon',
    roleKey: 'DOCTOR',
    designation: 'Medical Officer (MBBS)',
    facilityCode: 'PHC-BBSR',
    preferredLanguage: 'en',
    registrationNo: 'OMC-2014-22907',
    phone: '+91 90000 10003',
  },
  {
    email: 'mo.sahu@demo.triage',
    fullName: 'Dr. Rakesh Sahu',
    roleKey: 'MEDICAL_OFFICER',
    designation: 'District Medical Officer',
    facilityCode: 'DH-KHORDHA',
    preferredLanguage: 'en',
    registrationNo: 'OMC-2009-11042',
    phone: '+91 90000 10004',
  },
  {
    email: 'admin@demo.triage',
    fullName: 'Priya Nair',
    roleKey: 'SYSTEM_ADMIN',
    designation: 'Health Informatics Administrator',
    facilityCode: 'DH-KHORDHA',
    preferredLanguage: 'en',
    phone: '+91 90000 10005',
  },
  {
    email: 'worker.ravi@demo.triage',
    fullName: 'Ravi Kumar',
    roleKey: 'HEALTH_WORKER',
    designation: 'Health Worker, Industrial Unit',
    facilityCode: 'IHU-KALINGA',
    preferredLanguage: 'hi',
    phone: '+91 90000 10006',
  },
];

/** Roles offered by the demo switcher, in the order the demo walks through them. */
export const DEMO_SWITCH_ROLES = [
  'HEALTH_WORKER',
  'NURSE',
  'DOCTOR',
  'MEDICAL_OFFICER',
  'SYSTEM_ADMIN',
] as const;

/**
 * Patient-side demo account. Kept ONLY as seed data for the historical patient
 * records in the database; there is no patient login, portal or profile
 * anymore — intake is run by a health worker and approved by a nurse.
 */
export const DEMO_PATIENT = {
  email: 'patient.demo@demo.triage',
  fullName: 'Sunita Behera',
};
