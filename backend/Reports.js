function photoList_(user, d) {
  const { project, role } = requireProject_(user, d.projectId);
  return Db.filter('photos', p => p.project_id === project.id && p.status !== 'void' && (role !== 'petugas' || p.user_id === user.id)).reverse();
}

function dashboard_(user, d) {
  const projects = projectList_(user);
  const out = { projects: projects.length, active: projects.filter(p => p.status === 'aktif').length };
  if (!d.projectId) return out;
  const photos = photoList_(user, d);
  out.photos = photos.length;
  out.completed = photos.filter(p => p.status === 'completed').length;
  out.failed = photos.filter(p => p.status !== 'completed' && p.error).length;
  out.pending = photos.length - out.completed - out.failed;
  try {
    const { objects } = objectList_(user, d);
    out.objects = objects.length;
    out.done = objects.filter(o => o.status === 'selesai').length;
    out.process = objects.filter(o => o.status === 'proses').length;
    out.incomplete = objects.filter(o => o.missing.length).length;
    out.connection = 'ok';
  } catch (e) {
    if (!e.code) throw e;
    out.connection = e.message;
  }
  return out;
}

function monitoring_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin', 'viewer']);
  const { objects } = loadObjects_(project);
  const photos = Db.filter('photos', p => p.project_id === project.id && p.status === 'completed');
  return Db.filter('members', m => m.project_id === project.id && m.role === 'petugas').map(m => {
    const u = Db.get('users', m.user_id);
    const list = objects.filter(o => inScope_(u, project.id, 'petugas', o)).map(o => {
      const s = objectState_(project.id, o.key);
      return { key: o.key, nama: o.nama, desa: o.desa, status: s ? s.status : 'belum' };
    });
    return {
      user: publicUser_(u), objects: list.length, done: list.filter(o => o.status === 'selesai').length,
      photos: photos.filter(p => p.user_id === u.id).length, list
    };
  });
}

function activityList_(user, d) {
  if (d.projectId) requireProject_(user, d.projectId, ['admin']);
  else requireRole_(user, ['super_admin']);
  return Db.filter('activity', a => !d.projectId || a.project_id === d.projectId).slice(-300).reverse();
}

function integrationStatus_(user) {
  requireRole_(user, ['super_admin', 'admin']);
  return {
    account: Session.getEffectiveUser().getEmail(),
    driveFree: user.role === 'super_admin' ? DriveApp.getStorageLimit() - DriveApp.getStorageUsed() : null,
    retryTrigger: ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'retryPendingSyncs')
  };
}
