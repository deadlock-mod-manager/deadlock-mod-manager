import { useParams } from "react-router";
import { FriendModsContent } from "@/components/friends/friend-mods-content";
import ErrorBoundary from "@/components/shared/error-boundary";
import { useModDetailNavigation } from "@/hooks/use-mod-detail-navigation";
import { useToolbarBackButton } from "@/hooks/use-toolbar-back-button";

const FriendMods = () => {
  const { userId = "" } = useParams();
  const { collection, backLabel, goBack } = useModDetailNavigation();
  useToolbarBackButton(goBack, backLabel);

  return (
    <ErrorBoundary>
      <div className='flex h-full min-h-0 w-full flex-col px-4'>
        <div className='min-h-0 flex-1 overflow-auto pt-4 pb-24'>
          <FriendModsContent
            collection={collection}
            key={userId}
            userId={userId}
          />
        </div>
      </div>
    </ErrorBoundary>
  );
};

export default FriendMods;
