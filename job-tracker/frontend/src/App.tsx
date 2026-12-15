import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Placeholder } from "./pages/Placeholder";
import { Settings } from "./pages/Settings";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Placeholder title="Dashboard">The dashboard arrives in the next step.</Placeholder>} />
        <Route
          path="applications"
          element={<Placeholder title="Applications">The table, Kanban and side panel arrive in the next step.</Placeholder>}
        />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Placeholder title="Page not found">There is nothing at this address.</Placeholder>} />
      </Route>
    </Routes>
  );
}
