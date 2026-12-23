import { useEffect } from "react";
import { FoundryEmptyState } from "@/components/foundry/foundry-empty-state";
import { useFoundry } from "@/components/foundry/foundry-context";
import { FoundryShell } from "@/components/foundry/foundry-shell";

const FoundryWorkspace = () => {
  const { clearLoadFailure, status } = useFoundry();
  useEffect(() => clearLoadFailure, [clearLoadFailure]);

  if (status === "ready") {
    return <FoundryShell />;
  }
  return <FoundryEmptyState />;
};

const Foundry = () => (
  <div className='flex h-full w-full flex-col overflow-hidden px-7 pb-4'>
    <FoundryWorkspace />
  </div>
);

export default Foundry;
