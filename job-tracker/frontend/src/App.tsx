import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { ApplicationsPage } from "./pages/applications/ApplicationsPage";
import { Placeholder } from "./pages/Placeholder";
import { Settings } from "./pages/Settings";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Placeholder title="Dashboard">The dashboard arrives in the next step.</Placeholder>} />
        <Route path="applications" element={<ApplicationsPage />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Placeholder title="Page not found">There is nothing at this address.</Placeholder>} />
      </Route>
    </Routes>
  );
}
