import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { changeStatus } from "../../api/applications";
import { api } from "../../api/client";
import type { ApplicationList, ApplicationSummary } from "../../api/types";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { StatusChip } from "../../components/StatusChip";
import { companyLabel, todayInIndia } from "../../lib/format";
import { useIsViewer } from "../../lib/role";
import { ApplicationsTable, TableSkeleton } from "./ApplicationsTable";
import { NEEDS_CONFIRMATION } from "./fields";
import { KanbanBoard } from "./KanbanBoard";
import { ApplicationPanel } from "./panel/ApplicationPanel";
import { FilterBar } from "./FilterBar";
import { apiQuery, GHOSTED, hasFilters, hidesGhosted, readFilters, writeFilters, type Filters } from "./filters";
import styles from "./ApplicationsPage.module.css";
import { SyncLine } from "./SyncLine";
import { isView, ViewSwitch, type View } from "./ViewSwitch";

const SEARCH_DELAY_MS = 250;
const VIEW_KEY = "preppilot-view"; // the last view chosen, kept in this browser only

export function ApplicationsPage() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);
  const [search, setSearch] = useState(filters.q);
  const queryClient = useQueryClient();
  const viewer = useIsViewer();
  const navigate = useNavigate();
  const [pending, setPending] = useState<{ app: ApplicationSummary; status: string } | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [moved, setMoved] = useState("");
  const [moveError, setMoveError] = useState("");

  // The open application and the view live in the address too; filter changes keep them.
  const openId = params.get("app");
  const view: View = viewer
    ? "table" // moving cards is a change, so a guest gets the plain list
    : isView(params.get("view"))
    ? (params.get("view") as View)
    : isView(localStorage.getItem(VIEW_KEY))
      ? (localStorage.getItem(VIEW_KEY) as View)
      : "table";
  const withKept = (p: URLSearchParams) => {
    for (const key of ["view", "app"]) {
      const value = params.get(key);
      if (value) p.set(key, value);
    }
    return p;
  };
  const update = (next: Filters) => setParams(withKept(writeFilters(next)), { replace: true });
  const setOpenId = (id: string | null) => {
    if (viewer && id) return navigate(`/applications/${id}`); // a guest gets the read-only page
    const p = new URLSearchParams(params);
    if (id) p.set("app", id);
    else p.delete("app");
    setParams(p, { replace: true });
  };
  const chooseView = (next: View) => {
    localStorage.setItem(VIEW_KEY, next);
    const p = new URLSearchParams(params);
    p.set("view", next);
    setParams(p, { replace: true });
  };

  /** Moves one application. Accepted, Rejected and Withdrawn are confirmed first (Q5). */
  const requestMove = (app: ApplicationSummary, status: string) => {
    if (NEEDS_CONFIRMATION.includes(status)) setPending({ app, status });
    else void saveMove(app, status, false);
  };
  const saveMove = async (app: ApplicationSummary, status: string, confirm: boolean) => {
    setPending(null);
    setMovingId(app.id);
    setMoved("");
    setMoveError("");
    try {
      await changeStatus(app.id, app.status, status, confirm);
      setMoved(`Moved ${companyLabel(app.company)} to ${status}.`);
    } catch (e) {
      setMoveError(`Couldn't move ${companyLabel(app.company)}. ${e instanceof Error ? e.message : ""} Nothing was changed.`);
    } finally {
      setMovingId(null);
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
      void queryClient.invalidateQueries({ queryKey: ["application", app.id] });
    }
  };

  // The search box types freely; the list follows once typing pauses.
  useEffect(() => {
    if (search.trim() === filters.q) return;
    const timer = setTimeout(() => update({ ...filters, q: search.trim() }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, filters.q]);

  const query = useQuery({
    queryKey: ["applications", apiQuery(filters)],
    queryFn: () => api<ApplicationList>(`/api/applications?${apiQuery(filters)}`),
    placeholderData: (previous) => previous, // keep the rows on screen while a filter loads
  });

  // How many are hidden, for the toggle and the count line. One row is enough to read the total.
  const ghostedQuery = useQuery({
    queryKey: ["applications", "ghosted-count"],
    queryFn: () => api<ApplicationList>(`/api/applications?status=${GHOSTED}&limit=1`),
    staleTime: 30_000,
  });
  const ghostedCount = ghostedQuery.data?.total;
  const hidden = hidesGhosted(filters) && ghostedCount ? ghostedCount : 0;

  // Closing returns focus to the row that opened the panel (after it has left the screen).
  const closePanel = () => {
    const id = openId;
    setOpenId(null);
    setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-open-id="${CSS.escape(id ?? "")}"]`)?.focus();
    }, 0);
  };

  const clear = () => {
    setSearch("");
    update({ ...filters, statuses: [], q: "", review: false });
  };

  return (
    <section>
      <div className={styles.head}>
        <h1>Applications</h1>
        {!viewer && <SyncLine />}
      </div>
      <div className={styles.toolbar}>
        <FilterBar filters={filters} search={search} onSearch={setSearch} onChange={update} ghostedCount={ghostedCount} />
        {!viewer && <ViewSwitch view={view} onChange={chooseView} />}
      </div>
      <div className={`${styles.meta} muted`}>
        <span aria-live="polite">
          {query.data &&
            (query.data.total > query.data.items.length
              ? `Showing ${query.data.items.length} of ${query.data.total} applications`
              : `${query.data.total} ${query.data.total === 1 ? "application" : "applications"}`)}
          {query.data && hidden > 0 && `, ${hidden} Ghosted hidden`}
        </span>
        <span role="status">{moved}</span>
      </div>
      {moveError && (
        <p role="alert" className={styles.problem}>
          {moveError}
        </p>
      )}

      {query.isPending && (
        <div aria-busy="true">
          <p className="sr-only">Loading applications</p>
          <TableSkeleton />
        </div>
      )}

      {query.isError && (
        <div className={styles.state} role="alert">
          <p>
            <StatusChip kind="critical" label="Couldn't load applications" /> {query.error.message}
          </p>
          <p>Nothing was changed.</p>
          <button type="button" onClick={() => void query.refetch()}>
            <Icon name="refresh" />
            Retry
          </button>
        </div>
      )}

      {query.data && query.data.items.length === 0 && (
        <EmptyState icon="inbox" title={hasFilters(filters) ? "No applications match these filters" : "No applications yet"}>
          {hasFilters(filters) ? (
            <button type="button" onClick={clear}>
              Clear filters
            </button>
          ) : (
            <p>Use Sync now to bring in the Sheet, connect Google in Settings, or add one with Quick Add.</p>
          )}
        </EmptyState>
      )}

      {query.data && query.data.items.length > 0 && view === "kanban" && (
        <KanbanBoard items={query.data.items} onOpen={setOpenId} onMove={requestMove} movingId={movingId} />
      )}

      {query.data && query.data.items.length > 0 && view === "table" && (
        <ApplicationsTable
          items={query.data.items}
          sort={filters.sort}
          onSort={(sort) => update({ ...filters, sort })}
          today={todayInIndia()}
          onOpen={setOpenId}
        />
      )}

      {openId && <ApplicationPanel key={openId} id={openId} onClose={closePanel} />}

      {pending && (
        <Dialog title="Confirm the move" role="alertdialog" onClose={() => setPending(null)} initialFocus="button">
          <p>
            Move <strong>{companyLabel(pending.app.company)}</strong> to <strong>{pending.status}</strong>? You can change it again later.
          </p>
          <div className={styles.actions}>
            <button type="button" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={() => void saveMove(pending.app, pending.status, true)}>
              Yes, move to {pending.status}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
