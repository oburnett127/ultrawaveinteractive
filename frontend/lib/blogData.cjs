// Server-only. Cache validated values, never raw HTTP 200 bodies or failure UI.
const { validateFrontendConfig } = require('./productionConfig.cjs');
const messages = {
  not_found: 'Blog resource not found', authorization: 'Public blog access rejected',
  rate_limit: 'Blog API rate limited', upstream: 'Blog API unavailable',
  http: 'Unexpected blog HTTP status', network: 'Blog network request failed',
  timeout: 'Blog request timed out', invalid_json: 'Invalid blog JSON',
  invalid_response: 'Invalid blog response structure',
};
class BlogRetrievalError extends Error {
  constructor(category, status = null) {
    super(messages[category]);
    this.name = 'BlogRetrievalError';
    this.category = category;
    this.status = status;
  }
}
function validSummary(post) {
  return post && (typeof post.id === 'string' || Number.isSafeInteger(post.id)) &&
    typeof post.slug === 'string' && post.slug.length > 0 &&
    typeof post.title === 'string' && post.title.length > 0;
}
function validPost(post) {
  return validSummary(post) && typeof post.content === 'string' &&
    typeof post.createdAt === 'string' && Number.isFinite(Date.parse(post.createdAt)) &&
    (post.updatedAt == null || (typeof post.updatedAt === 'string' && Number.isFinite(Date.parse(post.updatedAt))));
}
function createBlogReader({ cache, fetchImpl = fetch, env = process.env, log = console.error, timeoutMs = 6000 }) {
  const { backendOrigin } = validateFrontendConfig(env);
  async function retrieve(kind, slug) {
    const route = kind === 'list' ? '/blog' : '/blog/[slug]';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let status = null, requestId = null;
    try {
      const path = kind === 'list' ? '/api/blog/list?limit=200' : `/api/blog/${encodeURIComponent(slug)}`;
      const res = await fetchImpl(`${backendOrigin}${path}`, { cache: 'no-store', signal: controller.signal });
      status = res.status;
      const id = res.headers?.get('x-request-id');
      // Backend-generated UUID only; arbitrary header text never enters logs.
      if (typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) requestId = id;
      if (!res.ok) {
        const category = status === 404 ? 'not_found' : [401,403].includes(status) ? 'authorization' :
          status === 429 ? 'rate_limit' : status >= 500 ? 'upstream' : 'http';
        throw new BlogRetrievalError(category, status);
      }
      let data;
      try { data = await res.json(); }
      catch (error) {
        if (controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') throw error;
        if (error instanceof SyntaxError) throw new BlogRetrievalError('invalid_json', status);
        throw error;
      }
      const result = kind === 'list' ? data?.posts : data?.post ?? data;
      const valid = kind === 'list' ? Array.isArray(result) && result.length <= 200 && result.every(validSummary) : validPost(result);
      if (!valid) throw new BlogRetrievalError('invalid_response', status);
      return result;
    } catch (cause) {
      const error = cause instanceof BlogRetrievalError ? cause : new BlogRetrievalError(
        controller.signal.aborted || ['TimeoutError','AbortError'].includes(cause?.name) ? 'timeout' : 'network', status);
      // A missing post is expected, but a missing list endpoint is a failure.
      if (!(kind === 'post' && error.status === 404)) log(JSON.stringify({
        event: 'blog_retrieval_failed', layer: 'frontend', route, category: error.category,
        status: error.status, requestId, timeout: error.category === 'timeout',
        message: error.message, cache: 'validated-data', revalidateSeconds: 60,
      }));
      throw error;
    } finally { clearTimeout(timer); }
  }
  // Include the origin in the key so different deployments cannot reuse data
  // from another backend. Exceptions are never cached. An authoritative post
  // 404 is a cacheable tombstone so deleted posts eventually disappear.
  return {
    getBlogList: cache(() => retrieve('list'), ['blog-list-v2', backendOrigin], { revalidate: 60 }),
    getBlogPost: cache(async slug => {
      try { return await retrieve('post', slug); }
      catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    }, ['blog-post-v2', backendOrigin], { revalidate: 60 }),
  };
}
module.exports = { createBlogReader, BlogRetrievalError };
