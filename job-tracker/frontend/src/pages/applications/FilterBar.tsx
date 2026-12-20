import { Icon } from "../../components/Icon";
import { hasFilters, type Filters } from "./filters";
import styles from "./FilterBar.module.css";
import { StatusFilter } from "./StatusFilter";

interface Props {
  filters: Filters;
  search: string;
  onSearch: (text: string) => void;
  onChange: (next: Filters) => void;
  /** How many Ghosted applications there are, once known. */
  ghostedCount?: number;
}

export function FilterBar({ filters, search, onSearch, onChange, ghostedCount }: Props) {
  return (
    <div className={styles.bar}>
      <label className={styles.search}>
        <span className="sr-only">Search company, job title or location</span>
        <Icon name="search" />
        <input
          type="search"
          placeholder="Search company, job title, location"
          value={search}
          maxLength={200}
          onChange={(e) => onSearch(e.target.value)}
        />
      </label>
      <StatusFilter selected={filters.statuses} onChange={(statuses) => onChange({ ...filters, statuses })} />
      <button type="button" aria-pressed={filters.review} onClick={() => onChange({ ...filters, review: !filters.review })}>
        Needs review only
      </button>
      {filters.statuses.length === 0 && (
        <button type="button" aria-pressed={filters.ghosted} onClick={() => onChange({ ...filters, ghosted: !filters.ghosted })}>
          {filters.ghosted ? "Ghosted shown" : "Show Ghosted"}
          {ghostedCount !== undefined && ` (${ghostedCount})`}
        </button>
      )}
      {filters.statuses.length > 0 && (
        <ul className={styles.active} aria-label="Active status filters">
          {filters.statuses.map((s) => (
            <li key={s}>
              <button
                type="button"
                className={styles.remove}
                aria-label={`Remove the ${s} filter`}
                onClick={() => onChange({ ...filters, statuses: filters.statuses.filter((x) => x !== s) })}
              >
                {s}
                <Icon name="x" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {hasFilters(filters) || search !== "" ? (
        <button
          type="button"
          className="btn-quiet"
          onClick={() => {
            onSearch("");
            onChange({ ...filters, statuses: [], q: "", review: false });
          }}
        >
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
