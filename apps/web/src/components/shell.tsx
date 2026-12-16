import { getShell } from "@/lib/data";
import { Sidebar } from "./sidebar";

export async function Shell() {
  return <Sidebar data={await getShell()} />;
}
