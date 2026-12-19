import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { ApplicationsPage } from "./pages/applications/ApplicationsPage";
import { ApplicationPage } from "./pages/applications/detail/ApplicationPage";
import { ContactPage } from "./pages/contacts/ContactPage";
import { ContactsPage } from "./pages/contacts/ContactsPage";
import { Dashboard } from "./pages/dashboard/Dashboard";
import { FollowupsPage } from "./pages/followups/FollowupsPage";
import { Placeholder } from "./pages/Placeholder";
import { Settings } from "./pages/Settings";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="applications" element={<ApplicationsPage />} />
        <Route path="applications/:id" element={<ApplicationPage />} />
        <Route path="contacts" element={<ContactsPage />} />
        <Route path="contacts/:id" element={<ContactPage />} />
        <Route path="followups" element={<FollowupsPage />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Placeholder title="Page not found">There is nothing at this address.</Placeholder>} />
      </Route>
    </Routes>
  );
}
