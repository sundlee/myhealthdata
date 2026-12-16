import Dashboard from "../../components/dashboard/Dashboard";
import { pageMetadata } from "../../lib/seo";

export const metadata = pageMetadata("메인 - 나의 건강 데이터");

export default function Page() {
  return <Dashboard />;
}
