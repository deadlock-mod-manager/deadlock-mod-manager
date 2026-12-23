import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { NavigateFunction } from "react-router";

import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { getMod } from "@/lib/api-client";
import { queryClient } from "@/lib/client";

const GAMEBANANA_HOST_SUFFIX = ".gamebanana.com";

const isGameBananaHost = (hostname: string): boolean =>
  hostname === "gamebanana.com" || hostname.endsWith(GAMEBANANA_HOST_SUFFIX);

const parseHrefToUrl = (href: string): URL | null => {
  try {
    return new URL(href);
  } catch {
    try {
      return new URL(href, "https://gamebanana.com/");
    } catch {
      return null;
    }
  }
};

const parseGameBananaCatalogModRemoteId = (href: string): string | null => {
  const url = parseHrefToUrl(href);
  if (!url) return null;
  if (!isGameBananaHost(url.hostname)) return null;

  const segments = url.pathname.split("/").filter((s) => s.length > 0);
  if (segments.length !== 2 || segments[0] !== "mods") return null;

  const id = segments[1];
  return /^\d+$/.test(id) ? id : null;
};

const snippetText = (node: HTMLElement) =>
  (node.textContent ?? "").replace(/\u00a0/g, " ").trimEnd();

const CopyableSnippet = ({
  tag: Tag,
  className,
  children,
  text,
  stopPropagation,
}: {
  tag: "pre" | "code";
  className: string;
  children: ReactNode[];
  text: string;
  stopPropagation?: boolean;
}) => {
  const { t } = useTranslation();
  const { copy, copied, failed } = useCopyToClipboard();
  const [hovered, setHovered] = useState(false);
  // A click closes the tooltip, so the result opens it again until the pointer
  // or focus leaves the snippet.
  const [showResult, setShowResult] = useState(false);

  const copyText = () => {
    if (text.length === 0) return;
    setShowResult(true);
    copy(text);
  };

  return (
    <Tooltip
      onOpenChange={setHovered}
      open={hovered || (showResult && (copied || failed))}>
      <TooltipTrigger asChild>
        <Tag
          className={className}
          role='button'
          tabIndex={0}
          onBlur={() => setShowResult(false)}
          onClick={(e: React.MouseEvent) => {
            if (stopPropagation) e.stopPropagation();
            copyText();
          }}
          onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            if (stopPropagation) e.stopPropagation();
            copyText();
          }}
          onMouseLeave={() => setShowResult(false)}>
          {children}
        </Tag>
      </TooltipTrigger>
      <TooltipContent>
        {t(
          copied
            ? "settings.copiedToClipboard"
            : failed && showResult
              ? "common.copyFailed"
              : "settings.copyToClipboardTooltip",
        )}
      </TooltipContent>
    </Tooltip>
  );
};

export const createMarkupLinkTransform = (navigate: NavigateFunction) => {
  return (node: HTMLElement, children: ReactNode[]): ReactNode => {
    if (node.tagName === "PRE") {
      return (
        <CopyableSnippet
          tag='pre'
          className={node.className}
          text={snippetText(node)}>
          {children}
        </CopyableSnippet>
      );
    }

    if (node.tagName === "CODE") {
      const parentTag = node.parentElement?.tagName;
      if (parentTag === "PRE" || parentTag === "A") return undefined;

      return (
        <CopyableSnippet
          tag='code'
          className={node.className}
          text={snippetText(node)}
          stopPropagation>
          {children}
        </CopyableSnippet>
      );
    }

    if (node.tagName !== "A") return undefined;

    const href = node.getAttribute("href");
    if (!href) return undefined;

    const openExternal = () => void openUrl(href);

    return (
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault();
          if (e.ctrlKey || e.metaKey || e.shiftKey) {
            openExternal();
            return;
          }
          const remoteId = parseGameBananaCatalogModRemoteId(href);
          if (!remoteId) {
            openExternal();
            return;
          }
          void (async () => {
            try {
              await queryClient.fetchQuery({
                queryKey: ["mod", remoteId],
                queryFn: () => getMod(remoteId),
                staleTime: 30_000,
              });
              navigate(`/mods/${remoteId}`);
            } catch {
              openExternal();
            }
          })();
        }}
        className='cursor-pointer break-words font-medium text-primary underline underline-offset-2 transition-colors hover:text-primary/90'>
        {children}
      </a>
    );
  };
};
