import { createRoot } from "react-dom/client";
import App from "./app/App.jsx";
import "./styles/index.css";
import {FormKeyboardRoot} from './app/components/ModalShell.jsx';

createRoot(document.getElementById("root")).render(<FormKeyboardRoot><App /></FormKeyboardRoot>);
