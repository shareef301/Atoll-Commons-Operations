import Workspace from './workspace';
import {requireUser} from './auth';
import {sessionForUser,visible} from '@/db/store';
import {telegramEnabled} from '@/server/telegram';
export const dynamic='force-dynamic';
export default async function Home(){
  const user=await requireUser();
  // Send the person's records with the page, so it opens without a second request.
  let initial=null;
  // The same JSON the API returns: database rows are not plain objects.
  try{initial=JSON.parse(JSON.stringify(visible(await sessionForUser(user))))}catch{/* The page shows the error and a retry. */}
  return <Workspace initial={initial} passwordAccess={process.env.AUTH_MODE === 'supabase'} connectedApps={process.env.MCP_ENABLED === 'true'} telegramAlerts={telegramEnabled()} />;
}
