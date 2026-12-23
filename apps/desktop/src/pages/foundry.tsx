import { FoundryEmptyState } from "@/components/foundry/foundry-empty-state";
import { useFoundry } from "@/components/foundry/foundry-context";
import { FoundryShell } from "@/components/foundry/foundry-shell";

const FoundryWorkspace = () => {
  const { status } = useFoundry();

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
