const AUTH_KEY = "LUNA_LUXE_AUTH_V1_DJJH189DNS08MDPXX_M921B1ZNDFI31DNNZX_OIUPSZCCSDMVNXLZA_DHSI27NNZCNUTENM_HTTP2026LLS";

module.exports = (req, res, next) => {
  const apiKey = req.headers["x-api-key"];

  if (!apiKey || apiKey !== process.env.API_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
};
