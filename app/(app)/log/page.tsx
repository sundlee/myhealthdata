import LogScreen from "../../../components/log/LogScreen";
import { pageMetadata } from "../../../lib/seo";

export const metadata = pageMetadata("기록");

export default function LogPage() {
  return <LogScreen />;
}
