const AUTH_KEY = "LUNA_LUXE_AUTH_V1_DJJH189DNS08MDPXX_M921B1ZNDFI31DNNZX_OIUPSZCCSDMVNXLZA_DHSI27NNZCNUTENM_HTTP2026LLS";

module.exports = function (req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ error: "Missing Authorization header" });
  }

  const token = authHeader.replace("Bearer ", "");

  if (token !== process.env.API_SECRET) {
    return res.status(403).json({ error: "Invalid API secret" });
  }

  next();
};
