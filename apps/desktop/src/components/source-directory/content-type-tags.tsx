import { Badge } from "@deadlock-mods/ui/components/badge";
import { useTranslation } from "react-i18next";
import {
  contentTypeLabelKey,
  knownContentTypes,
} from "@/lib/source-directory/utils";

export const ContentTypeTags = ({ ids }: { ids: string[] }) => {
  const { t } = useTranslation();
  const types = knownContentTypes(ids);
  if (types.length === 0) return null;
  return (
    <ul className='flex flex-wrap gap-1.5'>
      {types.map(({ id, name }) => (
        <li key={id}>
          <Badge className='font-normal' variant='outline'>
            {t(contentTypeLabelKey(id), { defaultValue: name })}
          </Badge>
        </li>
      ))}
    </ul>
  );
};
