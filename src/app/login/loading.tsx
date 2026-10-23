import { ClinicalLoader } from '@/components/ui/clinical-loader';

export default function LoginLoading() {
  return (
    <ClinicalLoader
      title="Novum Triage System"
      subtitle="Connecting to secure clinical environment..."
    />
  );
}
