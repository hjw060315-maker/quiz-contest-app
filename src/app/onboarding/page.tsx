import { redirect } from "next/navigation";
import { getViewer } from "@/server/session";
import { OnboardingForm } from "./OnboardingForm";

export default async function OnboardingPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (viewer.role) redirect("/");
  return (
    <section>
      <h1>역할 정하기</h1>
      <OnboardingForm suggestedName="" />
    </section>
  );
}
