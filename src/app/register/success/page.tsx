import { RegistrationSuccessView } from "@/components/register/RegistrationSuccessView";

export default async function RegisterSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ regId?: string }>;
}) {
  const { regId } = await searchParams;
  return <RegistrationSuccessView initialRegId={regId ?? ""} />;
}
