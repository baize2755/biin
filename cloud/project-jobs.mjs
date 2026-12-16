import crypto from 'node:crypto';

function failure(message, status = 400) {
  return Object.assign(Error(message), {status});
}

/**
 * One worker per ledger service. SQLite checkpoints outlive the phone session.
 * A restarted process waits for explicit retry before sending an interrupted batch again.
 */
export function createProjectJobs({store, execute, manualRestart=false, now = Date.now}) {
  const db = store.sqlite;
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_recognition_jobs (
      id TEXT PRIMARY KEY, actor TEXT NOT NULL, project_id TEXT NOT NULL,
      file_id TEXT NOT NULL, filename TEXT NOT NULL, sha256 TEXT NOT NULL, type TEXT NOT NULL,
      state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', result TEXT, input TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS project_recognition_by_project
      ON project_recognition_jobs(actor, project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS project_recognition_by_state
      ON project_recognition_jobs(state, created_at);
    CREATE TABLE IF NOT EXISTS project_recognition_parts (
      job_id TEXT NOT NULL REFERENCES project_recognition_jobs(id) ON DELETE CASCADE,
      batch_key TEXT NOT NULL, result TEXT NOT NULL,
      PRIMARY KEY (job_id, batch_key)
    );
  `);
  if (!db.prepare('PRAGMA table_info(project_recognition_jobs)').all().some(column=>column.name==='input')) {
    db.exec("ALTER TABLE project_recognition_jobs ADD COLUMN input TEXT NOT NULL DEFAULT '{}'");
  }
  db.prepare("UPDATE project_recognition_jobs SET state='failed', error=?, updated_at=? WHERE state='running'"+(manualRestart?" OR state='queued'":""))
    .run('识别服务重启，已完成的批次已保留。点继续识别可处理剩余批次。', now());

  const byId = db.prepare('SELECT * FROM project_recognition_jobs WHERE id=? AND actor=?');
  const findQueued = db.prepare("SELECT * FROM project_recognition_jobs WHERE state='queued' ORDER BY created_at LIMIT 1");
  const begin = db.prepare("UPDATE project_recognition_jobs SET state='running',stage='读取原件',updated_at=? WHERE id=? AND state='queued'");
  const finish = db.prepare("UPDATE project_recognition_jobs SET state='ready',stage='',result=?,updated_at=? WHERE id=? AND state='running'");
  const markFailed = db.prepare("UPDATE project_recognition_jobs SET state='failed',stage='',error=?,updated_at=? WHERE id=? AND state='running'");
  const progress = db.prepare("UPDATE project_recognition_jobs SET completed=?,total=?,stage=?,updated_at=? WHERE id=? AND state='running'");
  const partGet = db.prepare('SELECT result FROM project_recognition_parts WHERE job_id=? AND batch_key=?');
  const partPut = db.prepare('INSERT OR REPLACE INTO project_recognition_parts(job_id,batch_key,result) VALUES (?,?,?)');
  const dropParts = db.prepare('DELETE FROM project_recognition_parts WHERE job_id=?');
  let scheduled = false;
  let running = false;
  let stopped = false;

  function publicJob(row) {
    const input=JSON.parse(row.input||'{}');
    const signature=row.type==='signature'?{eventId:input.eventId,contractId:input.contractId,
      ...(row.result?{verification:JSON.parse(row.result).signature}:{})}:{};
    return {...signature,id:row.id, projectId:row.project_id, fileId:row.file_id, fileName:row.filename,
      type:row.type, state:row.state, completed:row.completed, total:row.total,
      stage:row.stage, error:row.error, createdAt:row.created_at, updatedAt:row.updated_at};
  }

  function ownJob(id, actor) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw failure('识别任务编号无效');
    const row = byId.get(id, actor);
    if (!row) throw failure('找不到识别任务', 404);
    return row;
  }

  function schedule() {
    if (scheduled || running || stopped) return;
    scheduled = true;
    setImmediate(() => {
      scheduled = false;
      drain().catch(error => console.error('项目识别任务队列读写失败', error.code || ''));
    });
  }

  async function drain() {
    running = true;
    try {
      while (!stopped) {
        const row = findQueued.get();
        if (!row) return;
        if (!begin.run(now(), row.id).changes) continue;
        const checkpoint = {
          read(key) {
            const entry = partGet.get(row.id, key);
            return entry ? JSON.parse(entry.result) : null;
          },
          save(key, result) {
            if (!stopped) partPut.run(row.id, key, JSON.stringify(result));
          },
          progress(completed, total, stage) {
            if (!stopped) progress.run(completed, total, stage.slice(0, 200), now(), row.id);
          }
        };
        try {
          const result = await execute(row, checkpoint);
          if (stopped) return;
          finish.run(JSON.stringify(result), now(), row.id);
          dropParts.run(row.id);
        } catch (error) {
          if (stopped) return;
          const expected = error?.constructor === Error && !error.code && typeof error.message === 'string';
          const message = expected ? error.message.slice(0, 240) : '读取原件或识别结果失败，请核对文件后重试。';
          markFailed.run(message, now(), row.id);
        }
      }
    } finally {
      running = false;
    }
  }

  function enqueue({actor, projectId, file, sha256, type, input = {}}) {
    const params=JSON.stringify(input);
    const prior = db.prepare(`SELECT * FROM project_recognition_jobs
      WHERE actor=? AND project_id=? AND sha256=? AND type=? AND input=? AND state IN ('queued','running','ready','failed')
      ORDER BY created_at DESC LIMIT 1`).get(actor, projectId, sha256, type, params);
    if (prior) return publicJob(prior);
    const active = db.prepare("SELECT count(*) AS n FROM project_recognition_jobs WHERE state IN ('queued','running')").get().n;
    if (active >= 32) throw failure('识别队列暂满，请等待已有任务完成后再添加。', 429);
    const id = crypto.randomUUID();
    const time = now();
    db.prepare(`INSERT INTO project_recognition_jobs(id,actor,project_id,file_id,filename,sha256,type,state,created_at,updated_at,input)
      VALUES (?,?,?,?,?,?,?,'queued',?,?,?)`).run(id, actor, projectId, file.id, file.name, sha256, type, time, time, params);
    schedule();
    return publicJob(ownJob(id, actor));
  }

  function retry(id, actor) {
    const row = ownJob(id, actor);
    if (row.state === 'failed') {
      db.prepare("UPDATE project_recognition_jobs SET state='queued',error='',updated_at=? WHERE id=? AND state='failed'").run(now(), id);
      schedule();
    }
    return publicJob(ownJob(id, actor));
  }

  function list(projectId, actor) {
    return db.prepare(`SELECT id,actor,project_id,file_id,filename,type,state,created_at,updated_at,completed,total,stage,error,input
      FROM project_recognition_jobs WHERE project_id=? AND actor=? AND type<>'signature' AND state<>'saved'
      ORDER BY created_at DESC`).all(projectId, actor).map(publicJob);
  }

  function signatureJobs(projectId, contractId, actor) {
    return db.prepare("SELECT * FROM project_recognition_jobs WHERE project_id=? AND actor=? AND type='signature' AND json_extract(input,'$.contractId')=? ORDER BY created_at DESC")
      .all(projectId,actor,contractId).map(publicJob);
  }

  function result(id, actor) {
    if (typeof id !== 'string') return null;
    const row = byId.get(id, actor);
    if (!row || row.state !== 'ready') return null;
    return JSON.parse(row.result);
  }

  function applied(id, actor) {
    db.prepare("UPDATE project_recognition_jobs SET state='saved',result=NULL,updated_at=? WHERE id=? AND actor=? AND state='ready'")
      .run(now(), id, actor);
  }

  return {enqueue, retry, list, signatureJobs, result, applied, resume:schedule, stop:() => { stopped = true; }};
}
