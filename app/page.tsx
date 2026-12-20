import Workspace from './workspace';
import {requireUser} from './auth';
import {telegramEnabled} from '@/server/telegram';
export const dynamic='force-dynamic';
export default async function Home(){
  await requireUser();
  return <Workspace passwordAccess={process.env.AUTH_MODE === 'supabase'} connectedApps={process.env.MCP_ENABLED === 'true'} telegramAlerts={telegramEnabled()} />;
}
