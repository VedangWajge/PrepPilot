import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";

/** Only the hosted site has a sign-in, so this shows nothing on your own computer. */
export function SignOut() {
  const status = useQuery({
    queryKey: ["system", "status"],
    queryFn: () => api<{ hosted?: boolean }>("/api/system/status"),
    staleTime: Infinity,
    retry: false,
  });
  if (!status.data?.hosted) return null;
  return (
    <form method="post" action="/logout">
      <button type="submit" className="btn-quiet">
        Sign out
      </button>
    </form>
  );
}
