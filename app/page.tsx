import { OnlineShell } from "./online-shell";
import { isOnlineDeployment } from "../server/lib/deployment";

export const dynamic = "force-dynamic";
export default async function Home() {
  // FARSHORE_DEPLOYMENT_MODE=online: the online edition, with no AI features (server/lib/deployment.ts).
  return <OnlineShell hosted={isOnlineDeployment()}/>;
}
