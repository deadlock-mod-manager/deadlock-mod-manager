import { useSidebar } from "@deadlock-mods/ui/components/sidebar";
import { Toaster } from "@deadlock-mods/ui/components/sonner";
import { QUESTION_TOASTER_ID } from "@deadlock-mods/ui/lib/toast-constants";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useOpenQuestionHeight } from "@/hooks/use-open-question-height";
import { useToastClicksOverDialogs } from "@/hooks/use-toast-clicks-over-dialogs";
import { useToastPosition } from "@/hooks/use-toast-position";

const EDGE_PX = 8;
const GAP_PX = 8;

/** Fills the area between the title bar and the status bar, whatever bars are showing. */
export const AppToaster = () => {
  const { t } = useTranslation();
  const position = useToastPosition();
  const { state } = useSidebar();
  const region = useRef<HTMLDivElement>(null);
  const questions = useRef<HTMLDivElement>(null);
  const questionHeight = useOpenQuestionHeight(questions);
  useToastClicksOverDialogs(region);

  const sidebarWidth =
    state === "collapsed" ? "--sidebar-width-icon" : "--sidebar-width";
  const offsetPast = (height: number) => ({
    top: EDGE_PX + height,
    bottom: `calc(var(--toast-bottom) + ${height}px)`,
    left: `calc(var(${sidebarWidth}) + 16px)`,
    right: 16,
  });
  const pushed = questionHeight > 0 ? questionHeight + GAP_PX : 0;

  return (
    <div className='contents' ref={region}>
      <Toaster
        className='!absolute'
        containerAriaLabel={t("toasts.region")}
        offset={offsetPast(pushed)}
        position={position}
        toastOptions={{ closeButtonAriaLabel: t("toasts.close") }}
        visibleToasts={questionHeight > 0 ? 1 : 3}
      />
      <div className='contents' ref={questions}>
        <Toaster
          className='dmm-questions !absolute'
          containerAriaLabel={t("toasts.questions")}
          id={QUESTION_TOASTER_ID}
          offset={offsetPast(0)}
          position={position}
          toastOptions={{ closeButtonAriaLabel: t("toasts.close") }}
          visibleToasts={Number.POSITIVE_INFINITY}
        />
      </div>
    </div>
  );
};
