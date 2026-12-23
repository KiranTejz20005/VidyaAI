import { redirect } from 'next/navigation';

/** Legacy URL. The live super-admin dashboard is /super-admin. */
export default function LegacySuperAdminDashboard() {
  redirect('/super-admin');
}
