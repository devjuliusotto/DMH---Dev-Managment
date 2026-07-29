export type ProjectConfig = {
  id: string;
  name: string;
  repository: string;
  localPath: string;
  adminWorkflow: string;
  stableWorkflow: string;
  sourceRef: string;
  workflowRef: string;
  stableBranch: string;
  adminTag: string;
};

export type ReleaseInfo = {
  name: string;
  tagName: string;
  publishedAt: string;
  url: string;
  prerelease: boolean;
};

export type RunInfo = {
  id: number;
  status: string;
  conclusion: string | null;
  createdAt: string;
  url: string;
  title: string;
};

export type Dashboard = {
  gitInstalled: boolean;
  ghInstalled: boolean;
  ghAuthenticated: boolean;
  ghUser: string | null;
  adminRelease: ReleaseInfo | null;
  stableRelease: ReleaseInfo | null;
  adminRun: RunInfo | null;
  stableRun: RunInfo | null;
  localBranch: string | null;
  localDirty: boolean | null;
  localSummary: string | null;
};
