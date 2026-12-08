import type { Metadata } from 'next';
import { IpadCheckDashboard } from '@/components/diagnostics/IpadCheckDashboard';

export const metadata: Metadata = {
  title: 'iPad Hardware Check — Stage Lab',
  robots: {
    index: false,
    follow: false,
  },
};

export default function IpadCheckPage() {
  return <IpadCheckDashboard />;
}
