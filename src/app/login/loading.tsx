import { ClinicalLoader } from '@/components/ui/clinical-loader';

export default function LoginLoading() {
  return (
    <ClinicalLoader
      title="Novum Triage"
      subtitle="Connecting to clinical workspace..."
    />
  );
}
