import { AppShell } from "@/components/app-shell";
import { ProductGroups } from "@/components/Products/product-groups";

export default function Page() {
  return <AppShell pathname="/dashboard/product-groups"><ProductGroups /></AppShell>;
}
