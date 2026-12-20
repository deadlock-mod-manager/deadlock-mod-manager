import {
  answerMissingSkins,
  useMissingSkinsPrompt,
} from "@/lib/squads/missing-skins-prompt";
import { MissingSkinsDialog } from "./missing-skins-dialog";

export const MissingSkinsPrompt = () => {
  const request = useMissingSkinsPrompt((state) => state.request);
  return request ? (
    <MissingSkinsDialog
      key={request.id}
      groups={request.groups}
      onAnswer={answerMissingSkins}
    />
  ) : null;
};
