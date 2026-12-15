import { DemoApp } from "@/components/guest/DemoApp";
export const metadata = {
  title: "Explore GearPack",
  robots: { index: false, follow: false },
};
export default function PreviewPage() {
  return <DemoApp />;
}
