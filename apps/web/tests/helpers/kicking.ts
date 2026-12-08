import { openDatabase } from "../../../api/src/db/connection.js";
import { migrateDatabase } from "../../../api/src/db/migrations.js";
import type { KickingSettings } from "../../src/components/league/gameplay/engine/kicking.js";
const db = openDatabase({filename:":memory:"});
migrateDatabase(db);
db.exec("INSERT INTO leagues(id,name) VALUES('kick','Kicking'); INSERT INTO settings_versions(id,league_id,version,label) VALUES('kick-settings','kick',1,'Kicking'); INSERT INTO seasons(id,league_id,season_number,display_name,settings_version_id) VALUES('kick-season','kick',1,'Season 1','kick-settings')");
export const kickingSettings: KickingSettings = JSON.parse((db.prepare("SELECT values_json FROM configuration_tables WHERE table_key='kicking_model'").get() as {values_json:string}).values_json).data;
db.close();
export const testKicker = (team: string) => ({name:`${team} Kicker`,team,position:"K","Leg Strength":80,"Kick Accuracy":80,Clutch:80});
