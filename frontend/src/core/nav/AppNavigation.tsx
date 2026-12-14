import { useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import Drawer from "@mui/material/Drawer";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import IconButton from "@mui/material/IconButton";
import MenuIcon from "@mui/icons-material/Menu";
import Box from "@mui/material/Box";
import Toolbar from "@mui/material/Toolbar";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import { moduleRegistry, useMyModules } from "../../modules";
import { useNavItems } from "./useNavItems";
import type { NavItem, UserType } from "./types";

interface AppNavigationProps {
  userType: UserType;
}

const DRAWER_WIDTH = 240;

/** The `navItem`s of the modules in the user's list (SR-015 AC 3, AC 5). */
function useModuleNavItems(): NavItem[] {
  const { data: modules } = useMyModules();
  return moduleRegistry
    .list()
    .flatMap((m) => (m.navItem && modules?.includes(m.moduleKey) ? [m.navItem] : []));
}

/** Rendered only when a registered module declares a `navItem`, so no module request otherwise. */
function ModuleNavEntries({ renderItem }: { renderItem: (item: NavItem) => React.ReactNode }) {
  return <>{useModuleNavItems().map(renderItem)}</>;
}

export function AppNavigation({ userType }: AppNavigationProps) {
  const { items } = useNavItems(userType);
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up("md"));
  const [mobileOpen, setMobileOpen] = useState(false);

  const renderItem = (item: NavItem) => (
    <ListItemButton
      key={item.path}
      selected={location.pathname === item.path}
      onClick={() => {
        navigate(item.path);
        setMobileOpen(false);
      }}
    >
      <ListItemText primary={item.label} />
    </ListItemButton>
  );

  const navList = (
    <List>
      {items.map(renderItem)}
      {moduleRegistry.list().some((m) => m.navItem) && <ModuleNavEntries renderItem={renderItem} />}
    </List>
  );

  if (isDesktop) {
    return (
      <Drawer
        variant="permanent"
        open
        sx={{
          width: DRAWER_WIDTH,
          flexShrink: 0,
          "& .MuiDrawer-paper": {
            width: DRAWER_WIDTH,
            boxSizing: "border-box",
            top: "64px",
          },
        }}
      >
        {navList}
      </Drawer>
    );
  }

  return (
    <>
      <Box sx={{ position: "fixed", top: 8, left: 8, zIndex: 1300 }}>
        <IconButton
          aria-label="open navigation"
          onClick={() => setMobileOpen(true)}
        >
          <MenuIcon />
        </IconButton>
      </Box>
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          "& .MuiDrawer-paper": {
            width: DRAWER_WIDTH,
            boxSizing: "border-box",
          },
        }}
      >
        {/* The header lies over the top of the viewport (PRB-121): start the list below it. */}
        <Toolbar />
        {navList}
      </Drawer>
    </>
  );
}
