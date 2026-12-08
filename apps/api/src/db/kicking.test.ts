import test from "node:test";
import assert from "node:assert/strict";
import { openDatabase } from "./connection.js";
import { migrateDatabase,loadMigrations } from "./migrations.js";

test("kicking upgrade fills existing ratings and settings; future seasons and imported players receive defaults",t=>{
  const db=openDatabase({filename:":memory:"});t.after(()=>db.close());
  migrateDatabase(db,loadMigrations().slice(0,11));
  db.exec("INSERT INTO leagues(id,name) VALUES('l','Test'); INSERT INTO settings_versions(id,league_id,version,label) VALUES('v','l',1,'Initial'); INSERT INTO seasons(id,league_id,season_number,display_name,settings_version_id) VALUES('s','l',1,'Season 1','v'); INSERT INTO players(id,league_id,display_name) VALUES('kelso','l','Kelso'); INSERT INTO player_season_ratings(id,season_id,player_id,version) VALUES('r','s','kelso',1)");
  migrateDatabase(db);
  assert.deepEqual(db.prepare("SELECT leg_strength,kick_accuracy,clutch FROM player_season_ratings WHERE id='r'").get(),{leg_strength:94,kick_accuracy:98,clutch:99});
  const config=JSON.parse((db.prepare("SELECT values_json FROM configuration_tables WHERE settings_version_id='v' AND table_key='kicking_model'").get() as {values_json:string}).values_json).data;
  assert.equal(config.rules.extraPointDistance,27);assert.equal(config.rules.clutchSeconds,240);assert.equal(config.clutchCoefficients[0],6.720345812222e-11);
  assert.equal(config.distanceCurve.find((r:any)=>r.distance===60).baselinePercent,36);
  db.exec("INSERT INTO settings_versions(id,league_id,version,label) VALUES('v2','l',2,'Next'); INSERT INTO seasons(id,league_id,season_number,display_name,settings_version_id) VALUES('s2','l',2,'Season 2','v2'); INSERT INTO players(id,league_id,display_name) VALUES('bunny','l','Bunny'); INSERT INTO player_season_ratings(id,season_id,player_id,version,kick_accuracy) VALUES('r2','s2','bunny',1,0)");
  assert.deepEqual(db.prepare("SELECT leg_strength,kick_accuracy,clutch FROM player_season_ratings WHERE id='r2'").get(),{leg_strength:80,kick_accuracy:0,clutch:96});
  assert.equal((db.prepare("SELECT count(*) AS n FROM configuration_tables WHERE settings_version_id='v2' AND table_key='kicking_model'").get() as {n:number}).n,1);
  assert.throws(()=>db.exec("UPDATE player_season_ratings SET kick_accuracy=101 WHERE id='r2'"),/CHECK/);
  assert.deepEqual(migrateDatabase(db),[]);
});
