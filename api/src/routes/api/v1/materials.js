import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import DB from "../../../db.js";
import { auth, checkRole } from "../../../auth.js";
const router = express.Router(),
  admin = checkRole("admin");
const root = fileURLToPath(
  new URL("../../../../../data/materials/files/", import.meta.url),
);
const types = {
  ".pdf": "application/pdf",
  ".pptx":
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
  ".cpp": "text/plain",
};
const fields =
  "id,title,chapter,description,filename,size_bytes,published,sort_order,question_id,created_at";
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    console.error("materials:", e.code || e.name);
    res
      .status(e.status || 500)
      .json({
        success: false,
        message: e.status
          ? e.message
          : "教材操作失敗，請確認資料表及伺服器設定",
      });
  }
};
const fail = (status, message) => Object.assign(new Error(message), { status });
const ok = (res, data) => res.json({ success: true, data });
router.use(auth, (req, res, next) =>
  req.user && ["admin", "member"].includes(req.user.role)
    ? next()
    : res.sendStatus(403),
);
async function get(req) {
  if (!/^\d+$/.test(req.params.id)) throw fail(400, "ID 錯誤");
  const [rows] = await DB.query("SELECT * FROM materials WHERE id=?", [
    req.params.id,
  ]);
  const m = rows[0];
  if (!m || (!m.published && req.user.role !== "admin"))
    throw fail(404, "找不到教材");
  return m;
}
function meta(b) {
  const title = String(b.title || "").trim(),
    chapter = String(b.chapter || ""),
    description = String(b.description || ""),
    sort = Number(b.sort_order || 0),
    qid = b.question_id ? Number(b.question_id) : null;
  if (
    !title ||
    title.length > 255 ||
    chapter.length > 120 ||
    description.length > 10000 ||
    !Number.isInteger(sort) ||
    Math.abs(sort) > 100000 ||
    (qid !== null && (!Number.isSafeInteger(qid) || qid < 1))
  )
    throw fail(400, "教材資訊格式錯誤");
  return [title, chapter, description, b.published === true ? 1 : 0, sort, qid];
}
router.get(
  "/",
  wrap(async (req, res) => {
    const [rows] = await DB.query(
      "SELECT " +
        fields +
        " FROM materials " +
        (req.user.role === "admin" ? "" : "WHERE published=1 ") +
        "ORDER BY sort_order,id",
    );
    ok(res, rows);
  }),
);
router.post(
  "/",
  admin,
  express.raw({ type: "application/octet-stream", limit: "20mb" }),
  wrap(async (req, res) => {
    const filename = String(req.query.filename || "");
    const ext = path.extname(filename).toLowerCase();
    if (
      !types[ext] ||
      filename.length > 255 ||
      /[\\/\x00-\x1f]/.test(filename) ||
      !Buffer.isBuffer(req.body) ||
      !req.body.length
    )
      throw fail(400, "不支援的檔案");
    if (ext === ".pdf" && req.body.subarray(0, 5).toString() !== "%PDF-")
      throw fail(400, "PDF 格式錯誤");
    if (
      [".pptx", ".docx"].includes(ext) &&
      req.body.subarray(0, 2).toString() !== "PK"
    )
      throw fail(400, "Office 格式錯誤");
    const key = randomUUID();
    await fs.mkdir(root, { recursive: true });
    const target = path.join(root, key);
    await fs.writeFile(target, req.body, { flag: "wx" });
    try {
      const [r] = await DB.query(
        "INSERT INTO materials(title,description,filename,storage_key,size_bytes) VALUES (?,?,?,?,?)",
        [filename, "", filename, key, req.body.length],
      );
      ok(res, { id: r.insertId });
    } catch (e) {
      await fs.unlink(target).catch(() => {});
      throw e;
    }
  }),
);
router.patch(
  "/:id",
  admin,
  wrap(async (req, res) => {
    const m = await get(req);
    await DB.query(
      "UPDATE materials SET title=?,chapter=?,description=?,published=?,sort_order=?,question_id=? WHERE id=?",
      [...meta(req.body), m.id],
    );
    ok(res, true);
  }),
);
router.delete(
  "/:id",
  admin,
  wrap(async (req, res) => {
    const m = await get(req);
    await DB.query("DELETE FROM materials WHERE id=?", [m.id]);
    await fs.unlink(path.join(root, m.storage_key)).catch(() => {});
    ok(res, true);
  }),
);
router.get(
  "/:id/file",
  wrap(async (req, res) => {
    const m = await get(req),
      ext = path.extname(m.filename).toLowerCase();
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    });
    res.type(types[ext] || "application/octet-stream");
    if (req.query.preview === "1" && [".pdf", ".txt", ".cpp"].includes(ext))
      res.set("Content-Disposition", "inline");
    else res.attachment(m.filename);
    res.sendFile(path.join(root, m.storage_key));
  }),
);
export default router;
