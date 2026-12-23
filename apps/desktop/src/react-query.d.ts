export type AppQueryMeta = {
  /** The caller shows its own error. */
  skipGlobalErrorHandler?: boolean;
  /** Translation key that titles the global error toast. */
  errorTitleKey?: string;
};

declare module "@tanstack/react-query" {
  interface Register {
    queryMeta: AppQueryMeta;
  }
}
