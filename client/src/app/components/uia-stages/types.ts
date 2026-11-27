import type { UIAAuthDict } from '@harrier/core';
import { AuthStageData } from '../../hooks/useUIAFlows';

export type StageComponentProps = {
  stageData: AuthStageData;
  submitAuthDict: (authDict: UIAAuthDict) => void;
  onCancel: () => void;
};
