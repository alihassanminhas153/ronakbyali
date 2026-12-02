import { Children, cloneElement, isValidElement } from "react";
import PageArt from "../art/PageArt";

export default function PageHeader({ art, title, subtitle, actions, className = "" }) {
  const actionChildren = isValidElement(actions) && actions.type === "div"
    ? Children.toArray(actions.props.children)
    : [];
  const updatedStatus = actionChildren.find((child) => isValidElement(child) && child.props["aria-live"]);
  const actionGroup = updatedStatus
    ? cloneElement(actions, { children: actionChildren.filter((child) => child !== updatedStatus) })
    : actions;

  const artNode = typeof art === "string"
    ? <PageArt name={art} size="header" decorative />
    : isValidElement(art)
      ? cloneElement(art, { className: `${art.props.className ?? ""} block w-36 max-w-full sm:w-32 lg:w-44` })
      : null;

  return (
    <header className={`rounded-xl border border-border bg-surface p-3 sm:p-4 lg:rounded-2xl lg:p-6 ${className}`}>
      <div className="grid min-w-0 grid-cols-2 items-center gap-x-3 gap-y-3 sm:grid-cols-[auto_minmax(0,1fr)] lg:flex lg:flex-row lg:flex-wrap lg:gap-4">
        {artNode && (
          <div className={`flex min-w-0 justify-center ${actions ? "col-start-1 row-start-1" : "col-span-2 justify-self-center sm:col-span-1 sm:justify-self-start"} shrink-0`}>
            {artNode}
          </div>
        )}
        <div className="sr-only min-w-0 sm:not-sr-only sm:col-start-2 sm:row-start-1 lg:flex-1">
          <h1 className="break-words font-display text-2xl font-bold leading-tight tracking-wide text-text sm:text-3xl lg:text-4xl">{title}</h1>
          {subtitle ? <p className="mt-1 hidden break-words text-xs text-muted sm:block sm:text-sm">{subtitle}</p> : null}
        </div>
        {actions ? (
          <div className={`col-start-2 row-start-1 flex w-full min-w-0 max-w-full flex-col items-stretch justify-center gap-2 [&>div]:min-w-0 [&>div]:w-full [&>div]:max-w-full [&>div]:flex-col [&>div]:items-stretch [&>div]:justify-center [&>div]:gap-2 [&>div>*]:w-full [&>div>*]:min-w-0 [&>div>*]:max-w-full [&>div>*]:justify-center sm:col-span-2 sm:col-start-auto sm:row-start-auto ${updatedStatus ? "sm:flex-col sm:items-end" : "sm:flex-row sm:items-center"} sm:flex-wrap sm:justify-end sm:gap-2 sm:[&>div]:w-full sm:[&>div]:flex-row sm:[&>div]:flex-wrap sm:[&>div]:items-center sm:[&>div]:justify-end sm:[&>div>*]:w-auto sm:[&>div>*]:basis-auto lg:col-span-1 lg:ml-auto lg:w-auto lg:justify-end lg:[&>div]:w-auto`}>
            {actionGroup}
            {updatedStatus && cloneElement(updatedStatus, { className: "flex w-full items-center justify-end gap-1.5 text-xs text-muted" })}
          </div>
        ) : null}
      </div>
    </header>
  );
}
