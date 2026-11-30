import {
  createContext,
  useCallback,
  useContext,
  useState,
  ReactNode,
} from "react";

interface HeaderContextType {
  title: string;
  setTitle: (title: string) => void;
  subtitle: ReactNode;
  setSubtitle: (subtitle: ReactNode) => void;
  actions: ReactNode;
  setActions: (actions: ReactNode) => void;
  suppressTitle: boolean;
  setSuppressTitle: (suppress: boolean) => void;
  hideBorder: boolean;
  setHideBorder: (hide: boolean) => void;
  clearHeader: () => void;
  refreshing: boolean;
  setRefreshing: (r: boolean) => void;
}

const HeaderContext = createContext<HeaderContextType | undefined>(undefined);

export function HeaderProvider({ children }: { children: ReactNode }) {
  const [title, setTitle] = useState<string>("");
  const [subtitle, setSubtitle] = useState<ReactNode>(null);
  const [actions, setActions] = useState<ReactNode>(null);
  const [suppressTitle, setSuppressTitle] = useState<boolean>(false);
  const [hideBorder, setHideBorder] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const clearHeader = useCallback(() => {
    setTitle("");
    setSubtitle(null);
    setActions(null);
    setSuppressTitle(false);
    setHideBorder(false);
  }, []);

  return (
    <HeaderContext.Provider
      value={{
        title,
        setTitle,
        subtitle,
        setSubtitle,
        actions,
        setActions,
        suppressTitle,
        setSuppressTitle,
        hideBorder,
        setHideBorder,
        clearHeader,
        refreshing,
        setRefreshing,
      }}
    >
      {children}
    </HeaderContext.Provider>
  );
}

const noop = () => {};
const defaultHeaderContext: HeaderContextType = {
  title: "",
  setTitle: noop,
  subtitle: null,
  setSubtitle: noop,
  actions: null,
  setActions: noop,
  suppressTitle: false,
  setSuppressTitle: noop,
  hideBorder: false,
  setHideBorder: noop,
  clearHeader: noop,
  refreshing: false,
  setRefreshing: noop,
};

export function useHeader(): HeaderContextType {
  const context = useContext(HeaderContext);
  return context ?? defaultHeaderContext;
}
