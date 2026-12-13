import { FileIcon } from "@phosphor-icons/react";
import { fileName } from "@/lib/modding";

export const VpkList = ({
  label,
  files,
}: {
  label: string;
  files: string[];
}) => (
  <div>
    <h3 className='mb-2 font-semibold text-muted-foreground text-xs'>
      {label}
    </h3>
    <ul className='space-y-1'>
      {files.map((path) => (
        <li
          className='flex items-start gap-2 break-all'
          key={path}
          title={path}>
          <FileIcon
            aria-hidden
            className='mt-0.5 size-4 shrink-0 text-muted-foreground'
          />
          {fileName(path)}
        </li>
      ))}
    </ul>
  </div>
);
