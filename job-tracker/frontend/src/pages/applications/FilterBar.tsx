import { STATUSES, type Status } from "../../lib/statuses";
import { hasFilters, type Filters } from "./filters";
import styles from "./FilterBar.module.css";

interface Props {
  filters: Filters;
  search: string;
  onSearch: (text: string) => void;
  onChange: (next: Filters) => void;
}

export function FilterBar({ filters, search, onSearch, onChange }: Props) {
  const toggleStatus = (s: Status) =>
    onChange({
      ...filters,
      statuses: filters.statuses.includes(s) ? filters.statuses.filter((x) => x !== s) : [...filters.statuses, s],
    });

  return (
    <div className={styles.bar}>
      <div className={styles.row}>
        <label>
          <span className="sr-only">Search company, job title or location</span>
          <input
            type="search"
            className={styles.search}
            placeholder="Search company, job title, location"
            value={search}
            maxLength={200}
            onChange={(e) => onSearch(e.target.value)}
          />
        </label>
        <button
          type="button"
          className={styles.chip}
          aria-pressed={filters.review}
          onClick={() => onChange({ ...filters, review: !filters.review })}
        >
          Needs review only
        </button>
        {hasFilters(filters) || search !== "" ? (
          <button
            type="button"
            onClick={() => {
              onSearch("");
              onChange({ ...filters, statuses: [], q: "", review: false });
            }}
          >
            Clear filters
          </button>
        ) : null}
      </div>
      <ul className={styles.chips} aria-label="Filter by status">
        {STATUSES.map((s) => {
          const on = filters.statuses.includes(s);
          return (
            <li key={s}>
              <button type="button" className={styles.chip} aria-pressed={on} onClick={() => toggleStatus(s)}>
                {on && (
                  <span className={styles.tick} aria-hidden="true">
                    ✓
                  </span>
                )}
                {s}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
