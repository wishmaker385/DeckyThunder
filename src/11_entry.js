export default definePlugin(() => {
  routerHook.addRoute(FULL_ROUTE, FullManagerPage, { exact: true });

  return {
    name: "DeckyThunder",
    titleView: h(
      "div",
      { className: window.DFL.staticClasses.Title },
      "DeckyThunder"
    ),
    content: h(SidebarContent, null),
    icon: h(ThunderIcon, null),
    onDismount() {
      routerHook.removeRoute(FULL_ROUTE);
    },
  };
});
