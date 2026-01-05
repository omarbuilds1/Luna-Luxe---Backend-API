const AUTH_KEY = "LUNA_LUXE_AUTH_V1_DJJH189DNS08MDPXX_M921B1ZNDFI31DNNZX_OIUPSZCCSDMVNXLZA_DHSI27NNZCNUTENM_HTTP2026LLS";

module.exports = function auth(req, res, next) {
  const key = req.headers["x-auth-key"];

  if (!key || key !== AUTH_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
};
