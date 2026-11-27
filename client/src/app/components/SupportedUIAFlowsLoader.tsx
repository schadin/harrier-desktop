import { ReactNode } from 'react';
import type { UIAFlow } from '../../types/matrix/uia';
import { useSupportedUIAFlows } from '../hooks/useUIAFlows';

export function SupportedUIAFlowsLoader({
  flows,
  supportedStages,
  children,
}: {
  supportedStages: readonly string[];
  flows: readonly UIAFlow[];
  children: (supportedFlows: readonly UIAFlow[]) => ReactNode;
}) {
  const supportedFlows = useSupportedUIAFlows(flows, supportedStages);

  return children(supportedFlows);
}
