import ReactDOM from "react-dom/client";
import { NativeDocument } from "./NativeDocument";
import "../../../../src/styles/base.css";
import "../../../../src/styles/editor.css";
import "../../../../src/styles/themes.css";
import "katex/dist/katex.min.css";
import "highlight.js/styles/github.css";
import "./native.css";

ReactDOM.createRoot(document.getElementById("root")!).render(<NativeDocument />);
