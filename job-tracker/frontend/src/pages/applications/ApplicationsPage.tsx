import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import type { ApplicationList } from "../../api/types";
import { StatusChip } from "../../components/StatusChip";
import { todayInIndia } from "../../lib/format";
import { ApplicationsTable, TableSkeleton } from "./ApplicationsTable";
import { ApplicationPanel } from "./panel/ApplicationPanel";
import { FilterBar } from "./FilterBar";
import { apiQuery, hasFilters, readFilters, writeFilters, type Filters } from "./filters";
import styles from "./ApplicationsPage.module.css";
import { SyncLine } from "./SyncLine";

const SEARCH_DELAY_MS = 250;

export function ApplicationsPage() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);
  const [search, setSearch] = useState(filters.q);
  const [openId, setOpenId] = useState<string | null>(null);

  const update = (next: Filters) => setParams(writeFilters(next), { replace: true });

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
        <SyncLine />
      </div>
      <FilterBar filters={filters} search={search} onSearch={setSearch} onChange={update} />
      <div aria-live="polite" className={`${styles.count} muted`}>
        {query.data &&
          (query.data.total > query.data.items.length
            ? `Showing ${query.data.items.length} of ${query.data.total} applications`
            : `${query.data.total} ${query.data.total === 1 ? "application" : "applications"}`)}
      </div>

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
            Retry
          </button>
        </div>
      )}

      {query.data && query.data.items.length === 0 && (
        <div className={styles.state}>
          {hasFilters(filters) ? (
            <>
              <p>No applications match these filters.</p>
              <button type="button" onClick={clear}>
                Clear filters
              </button>
            </>
          ) : (
            <p>No applications yet. Use Sync now to bring in the Sheet, or connect Google in Settings.</p>
          )}
        </div>
      )}

      {query.data && query.data.items.length > 0 && (
        <ApplicationsTable
          items={query.data.items}
          sort={filters.sort}
          onSort={(sort) => update({ ...filters, sort })}
          today={todayInIndia()}
          onOpen={setOpenId}
        />
      )}

      {openId && <ApplicationPanel key={openId} id={openId} onClose={closePanel} />}
    </section>
  );
}
