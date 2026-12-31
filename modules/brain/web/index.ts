// 个股研判在网页上的部分：侧栏和手机底栏的入口。只引用网页插口的类型，不引用引擎的模块代码。
import type { WebModule } from "@aihot/web/modules";
import { L } from "@aihot/contracts/i18n";
import { IconResearch } from "./icons.tsx";

const brain: WebModule = {
  name: "brain",
  sidebar: {
    sectionKey: "research",
    section: L("研判", "Research"),
    items: [{ to: "/", label: L("个股研判", "Stock Research"), icon: IconResearch, end: true }],
  },
  tabs: [{ key: "brain", to: "/", label: L("研判", "Research"), icon: IconResearch }],
};

export default brain;
