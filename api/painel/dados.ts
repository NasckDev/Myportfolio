import { getDb } from "../_db.js";
import { createDataHandler } from "../_painel/data.js";

/** GET/POST /api/painel/dados: números, visitas e etiquetas do painel (só com a sessão do dono). */
export default createDataHandler(getDb);
