import { useCallback, useEffect } from "react";
import { useNavigate } from "react-router";
import { create } from "zustand";

type ToolbarBack = { onClick: () => void; label?: string };

export const useToolbarBack = create<{ back: ToolbarBack | null }>(() => ({
  back: null,
}));

export const useToolbarBackButton = (onClick: () => void, label?: string) => {
  useEffect(() => {
    useToolbarBack.setState({ back: { onClick, label } });
    return () => useToolbarBack.setState({ back: null });
  }, [onClick, label]);
};

export const useToolbarBackLink = (to: string, label?: string) => {
  const navigate = useNavigate();
  useToolbarBackButton(
    useCallback(() => navigate(to), [navigate, to]),
    label,
  );
};
