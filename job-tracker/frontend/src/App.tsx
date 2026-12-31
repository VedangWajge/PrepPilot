import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { useIsViewer } from "./lib/role";
import { ApplicationsPage } from "./pages/applications/ApplicationsPage";
import { ApplicationPage } from "./pages/applications/detail/ApplicationPage";
import { ContactPage } from "./pages/contacts/ContactPage";
import { ContactsPage } from "./pages/contacts/ContactsPage";
import { Dashboard } from "./pages/dashboard/Dashboard";
import { FollowupsPage } from "./pages/followups/FollowupsPage";
import { Placeholder } from "./pages/Placeholder";
import { Settings } from "./pages/Settings";
import { SharedWithMe } from "./pages/shared/SharedWithMe";

/** A view-only guest sees only the dashboard and applications. */
function OwnerOnly({ children }: { children: React.ReactNode }) {
  const viewer = useIsViewer();
  return viewer ? <Placeholder title="Not available">This page is not available to view-only guests.</Placeholder> : children;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="applications" element={<ApplicationsPage />} />
        <Route path="applications/:id" element={<ApplicationPage />} />
        <Route path="contacts" element={<OwnerOnly><ContactsPage /></OwnerOnly>} />
        <Route path="contacts/:id" element={<OwnerOnly><ContactPage /></OwnerOnly>} />
        <Route path="followups" element={<OwnerOnly><FollowupsPage /></OwnerOnly>} />
        <Route path="settings" element={<OwnerOnly><Settings /></OwnerOnly>} />
        <Route path="shared" element={<OwnerOnly><SharedWithMe /></OwnerOnly>} />
        <Route path="*" element={<Placeholder title="Page not found">There is nothing at this address.</Placeholder>} />
      </Route>
    </Routes>
  );
}
