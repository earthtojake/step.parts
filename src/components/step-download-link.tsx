"use client";

import { forwardRef, type ComponentPropsWithoutRef } from "react";

type StepDownloadLinkProps = Omit<ComponentPropsWithoutRef<"a">, "download" | "href"> & {
  href: string;
  fileName: string;
};

export const StepDownloadLink = forwardRef<HTMLAnchorElement, StepDownloadLinkProps>(
  ({ href, fileName, children, ...props }, ref) => {
    return (
      <a {...props} ref={ref} href={href} download={fileName}>
        {children}
      </a>
    );
  },
);

StepDownloadLink.displayName = "StepDownloadLink";
