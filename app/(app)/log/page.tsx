import LogScreen from "../../../components/log/LogScreen";
import { pageMetadata } from "../../../lib/seo";

export const metadata = pageMetadata("기록 - 나의 건강 데이터");

export default function LogPage() {
  return <LogScreen />;
}
